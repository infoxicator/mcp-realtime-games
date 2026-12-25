import {
  EMERGENCY_BUTTON, REPAIRS, ROOMS, TASKS, canSee, distance, findPath, placeName, roomAt, slide, spotIn, taskById, ventIn,
  type Point, type RoomId, type Sabotage,
} from "./map";
import {
  CHATGPT, COLORS, DEFAULT_SETTINGS,
  type Ballot, type Color, type Command, type Doing, type Effect, type FeedItem, type Kind, type Line, type Order, type Outcome, type Phase,
  type Role, type Self, type Settings, type Tone, type View,
} from "./protocol";
import { botHearsChat, botMeets, botSees, botThinks, newBrain, type Brain } from "./bots";

export const SPEED = 4.6;
/** A little faster than the one in front, or nobody ever catches up. */
const CHASE_SPEED = SPEED * 1.18;
export const KILL_RANGE = 1.8;
export const REPORT_RANGE = 2.6;
export const USE_RANGE = 1.5;
const VISION = { crewmate: 8, impostor: 9, dark: 3 };
const TASKS_EACH = 5;
const TASK_MS = 6000;
const REPAIR_MS = 3000;
const CRITICAL_MS = 45_000;
const SABOTAGE_COOLDOWN = 28_000;
const RESULT_MS = 7000;
const IDLE_BEFORE_PATROL = 6000;
/** After this, a bot plays for somebody whose connection is gone. */
export const TAKEOVER_MS = 15_000;

export type Plan =
  | { kind: "walk"; room: RoomId; path: Point[] }
  | { kind: "wander"; path: Point[] }
  | { kind: "follow"; color: Color; path: Point[]; pathAt: number; seenAt: number }
  | { kind: "task"; id: string; path: Point[] }
  | { kind: "repair"; system: Sabotage; path: Point[] }
  | { kind: "kill"; color: Color; path: Point[]; pathAt: number; until: number }
  | { kind: "vent"; from: RoomId; to: RoomId; path: Point[] }
  | { kind: "report"; color: Color; path: Point[] }
  | { kind: "meeting"; path: Point[] };

export interface Player {
  color: Color; name: string; kind: Kind; connected: boolean; lostAt: number; speaking: boolean;
  role: Role; alive: boolean; knownDead: boolean; killedBy: Color | null;
  x: number; y: number; left: boolean; moving: boolean;
  input: Point; plan: Plan | null; doing: Doing | null; doingSince: number;
  tasks: { id: string; done: boolean }[];
  killAt: number; meetingsLeft: number; idleSince: number;
  toast: { text: string; tone: Tone; until: number } | null;
  order: Order | null;
  brain: Brain;
}

interface Meeting { by: Color; body: Color | null; bodyRoom: string | null; endsAt: number; votes: Partial<Record<Color, Ballot>>; lines: Line[] }
export interface Body extends Point { color: Color; killer: Color; at: number }

/** Plain data, so that the Durable Object can store it. */
export interface GameState {
  room: string; clock: number; phase: Phase; settings: Settings; host: Color | null; nextId: number;
  players: Partial<Record<Color, Player>>;
  bodies: Body[];
  effects: (Effect & { until: number; seenBy: Color[] })[];
  sabotage: { system: Sabotage; endsAt: number | null; repaired: number } | null;
  sabotageAt: number; meetingAt: number;
  meeting: Meeting | null;
  result: { ejected: Color | null; wasImpostor: boolean; tie: boolean; votes: Partial<Record<Color, Ballot>>; until: number } | null;
  over: { winner: "crew" | "impostor"; reason: string; impostor: Color } | null;
  feed: (FeedItem & { until: number })[];
}

const title = (color: Color) => color.toUpperCase();
const SYSTEM_NAME: Record<Sabotage, string> = { lights: "LIGHTS", reactor: "REACTOR", o2: "OXYGEN" };

export class Game {
  readonly state: GameState;
  constructor(room: string, readonly random: () => number = Math.random, saved?: GameState) {
    this.state = saved ?? {
      room, clock: 0, phase: "lobby", settings: { ...DEFAULT_SETTINGS }, host: null, nextId: 1, players: {}, bodies: [], effects: [],
      sabotage: null, sabotageAt: 0, meetingAt: 0, meeting: null, result: null, over: null, feed: [],
    };
  }

  // ==========================================================================
  // Seats
  // ==========================================================================

  get players() { return COLORS.flatMap((color) => this.state.players[color] ?? []); }
  get living() { return this.players.filter(({ alive }) => alive); }
  player(color: Color) { return this.state.players[color]; }
  pick<T>(items: readonly T[]): T { return items[Math.floor(this.random() * items.length)]; }

  /** Gives a person a seat in the lobby, or null if there is none. */
  addHuman(name: string): Player | null {
    if (this.state.phase !== "lobby") return null;
    const color = COLORS.find((candidate) => candidate !== CHATGPT && !this.state.players[candidate]);
    if (!color) return null;
    const player = this.seat(color, name || title(color), "human");
    this.state.host ??= color;
    return player;
  }

  /** ChatGPT can also take over its own seat from the bot that keeps it warm. */
  addChatGpt(): Player {
    const known = this.state.players[CHATGPT];
    if (known) {
      if (known.kind === "bot") {
        known.kind = "chatgpt"; known.name = "ChatGPT"; known.connected = true;
        known.plan = null; known.idleSince = this.state.clock;
        this.say("ChatGPT takes over CYAN", CHATGPT);
      }
      return known;
    }
    return this.seat(CHATGPT, "ChatGPT", "chatgpt");
  }

  private seat(color: Color, name: string, kind: Kind): Player {
    const seatNumber = COLORS.indexOf(color);
    const angle = (seatNumber / COLORS.length) * Math.PI * 2;
    return this.state.players[color] = {
      color, name: name.slice(0, 16), kind, connected: true, lostAt: 0, speaking: false,
      role: "crewmate", alive: true, knownDead: false, killedBy: null,
      x: 38 + Math.cos(angle) * 4.2, y: 8.5 + Math.sin(angle) * 3, left: Math.cos(angle) > 0, moving: false,
      input: { x: 0, y: 0 }, plan: null, doing: null, doingSince: 0, tasks: [], killAt: 0, meetingsLeft: 1, idleSince: this.state.clock,
      toast: null, order: null, brain: newBrain(),
    };
  }

  setConnected(color: Color, connected: boolean) {
    const player = this.state.players[color];
    if (!player || player.connected === connected) return;
    player.connected = connected;
    player.lostAt = this.state.clock;
    player.input = { x: 0, y: 0 };
    if (!connected) player.speaking = false;
    if (connected && player.kind === "human") { player.plan = null; player.doing = null; }
    if (this.state.host === color && !connected || !this.state.host)
      this.state.host = this.players.find(({ kind, connected: here }) => kind === "human" && here)?.color ?? this.state.host;
  }

  /** Only in the lobby. A match needs its players. */
  remove(color: Color) {
    if (this.state.phase !== "lobby") return;
    delete this.state.players[color];
    if (this.state.host === color) this.state.host = this.players.find(({ kind }) => kind === "human")?.color ?? null;
  }

  configure(change: Partial<Settings>) {
    if (this.state.phase !== "lobby" && this.state.phase !== "over") return;
    const next = { ...this.state.settings, ...change };
    const within = (value: number, low: number, high: number) => Math.min(high, Math.max(low, Math.round(Number(value) || low)));
    this.state.settings = {
      players: within(next.players, 4, 6),
      bots: next.bots === "sharp" ? "sharp" : "chill",
      impostor: next.impostor === "chatgpt" || next.impostor === "not-chatgpt" ? next.impostor : "random",
      killCooldown: within(next.killCooldown, 5, 60),
      meetingSeconds: within(next.meetingSeconds, 20, 180),
      patrol: Boolean(next.patrol), revealActions: Boolean(next.revealActions),
    };
  }

  // ==========================================================================
  // A match
  // ==========================================================================

  start(): boolean {
    const { state } = this;
    if (state.phase !== "lobby" || !this.players.length) return false;
    // CYAN always plays, also when ChatGPT is not here yet, so that it can take over.
    if (!state.players[CHATGPT]) this.seat(CHATGPT, "Bot", "bot");
    for (const color of COLORS)
      if (!state.players[color] && this.players.length < state.settings.players) this.seat(color, "Bot", "bot");
    const players = this.players;
    const others = players.filter(({ color }) => color !== CHATGPT);
    const impostor = state.settings.impostor === "chatgpt" ? state.players[CHATGPT]! : this.pick(state.settings.impostor === "random" ? players : others);
    players.forEach((player) => {
      player.role = player === impostor ? "impostor" : "crewmate";
      player.alive = true; player.knownDead = false; player.killedBy = null; player.meetingsLeft = 1;
      player.toast = null; player.order = null; player.brain = newBrain();
      player.tasks = this.dealTasks();
    });
    state.bodies = []; state.effects = []; state.over = null; state.result = null; state.meeting = null; state.sabotage = null; state.feed = [];
    this.resume(12_000);
    state.sabotageAt = state.clock + 20_000;
    this.say("The match has started. Look at your screen for your role.", null);
    return true;
  }

  private dealTasks() {
    const deck = [...TASKS];
    const dealt: { id: string; done: boolean }[] = [];
    const rooms = new Set<RoomId>();
    while (dealt.length < TASKS_EACH) {
      const [card] = deck.splice(Math.floor(this.random() * deck.length), 1);
      if (rooms.has(card.room)) continue;
      rooms.add(card.room);
      dealt.push({ id: card.id, done: false });
    }
    return dealt;
  }

  /** Everybody back to the Cafeteria table. */
  private resume(killDelay: number) {
    const { state } = this;
    state.phase = "playing"; state.meeting = null; state.result = null; state.bodies = []; state.effects = [];
    this.players.forEach((player, index) => {
      const angle = (index / this.players.length) * Math.PI * 2;
      player.x = 38 + Math.cos(angle) * 3.6; player.y = 8.5 + Math.sin(angle) * 2.9;
      player.left = Math.cos(angle) > 0;
      player.input = { x: 0, y: 0 }; player.plan = null; player.doing = null; player.moving = false;
      player.killAt = state.clock + killDelay; player.idleSince = state.clock;
      if (player.order?.status === "active") player.order = null;
      player.brain.thinkAt = state.clock + 500 + this.random() * 2500;
    });
    state.meetingAt = state.clock + 12_000;
    state.sabotageAt = Math.max(state.sabotageAt, state.clock + 12_000);
  }

  backToLobby() {
    const { state } = this;
    if (state.phase !== "over") return false;
    state.phase = "lobby"; state.over = null; state.bodies = []; state.effects = []; state.feed = []; state.sabotage = null;
    for (const player of this.players) {
      if (player.kind === "bot" || (player.kind === "human" && !player.connected)) delete state.players[player.color];
      else this.seat(player.color, player.name, player.kind).connected = player.connected;
    }
    if (state.host && !state.players[state.host]) state.host = this.players.find(({ kind }) => kind === "human")?.color ?? null;
    return true;
  }

  private finish(winner: "crew" | "impostor", reason: string) {
    const { state } = this;
    if (state.phase === "over") return;
    state.phase = "over"; state.sabotage = null; state.meeting = null; state.result = null;
    state.over = { winner, reason, impostor: this.players.find(({ role }) => role === "impostor")!.color };
    for (const player of this.players) { player.plan = null; player.doing = null; player.moving = false; }
  }

  get progress() {
    const tasks = this.players.filter(({ role }) => role === "crewmate").flatMap((player) => player.tasks);
    return tasks.length ? tasks.filter(({ done }) => done).length / tasks.length : 0;
  }

  /** True if the match is over. */
  private checkWin() {
    const impostor = this.living.some(({ role }) => role === "impostor");
    const crew = this.living.filter(({ role }) => role === "crewmate").length;
    if (!impostor) this.finish("crew", "The impostor is gone.");
    else if (crew <= 1) this.finish("impostor", "Only one crewmate is left.");
    else if (this.progress >= 1) this.finish("crew", "Every task is done.");
    return this.state.phase === "over";
  }

  say(text: string, color: Color | null, tone: Tone = "info") {
    this.state.feed.push({ id: this.state.nextId++, text, color, tone, until: this.state.clock + 7000 });
    if (this.state.feed.length > 6) this.state.feed.shift();
  }
  tell(player: Player, text: string, tone: Tone = "info") {
    player.toast = { text, tone, until: this.state.clock + 4500 };
  }
  private effect(kind: Effect["kind"], at: Point, color: Color) {
    const seenBy = this.players.filter((player) => player.color === color || this.sees(player, at)).map((player) => player.color);
    this.state.effects.push({ id: this.state.nextId++, kind, x: at.x, y: at.y, color, until: this.state.clock + 1600, seenBy });
    return seenBy;
  }

  // ==========================================================================
  // Sight
  // ==========================================================================

  vision(player: Player) {
    if (!player.alive) return 0;
    if (player.role === "impostor") return VISION.impostor;
    return this.state.sabotage?.system === "lights" ? VISION.dark : VISION.crewmate;
  }
  sees(player: Player, at: Point) {
    return !player.alive || canSee(player, at, this.vision(player));
  }

  // ==========================================================================
  // Time
  // ==========================================================================

  tick(ms: number) {
    const { state } = this;
    state.clock += ms;
    state.effects = state.effects.filter(({ until }) => until > state.clock);
    state.feed = state.feed.filter(({ until }) => until > state.clock);
    for (const player of this.players) if (player.toast && player.toast.until <= state.clock) player.toast = null;
    if (state.phase === "playing") this.play(ms);
    else if (state.phase === "meeting") this.meet();
    else if (state.phase === "result" && state.result!.until <= state.clock && !this.checkWin()) this.resume(state.settings.killCooldown * 600);
  }

  private isDriven(player: Player) {
    return player.kind === "bot" || (player.kind === "human" && !player.connected && this.state.clock - player.lostAt > TAKEOVER_MS);
  }

  private play(ms: number) {
    const { state } = this;
    for (const player of this.players) {
      if (this.isDriven(player)) { botSees(this, player); botThinks(this, player); }
      else if (player.kind === "chatgpt") this.patrol(player);
      const from = { x: player.x, y: player.y };
      if (player.plan) this.advance(player, ms);
      else if (player.kind === "human" && player.connected) this.steer(player, ms);
      if (state.phase !== "playing") return;
      player.moving = distance(from, player) > 0.01;
      if (player.moving && Math.abs(player.x - from.x) > 0.005) player.left = player.x < from.x;
      if (player.moving || player.plan || player.doing) player.idleSince = state.clock;
      if (player.doing?.kind === "task" && player.kind !== "human" && player.doing.until <= state.clock) this.completeTask(player, player.doing.id);
      if (state.phase !== "playing") return;
    }
    const { sabotage } = state;
    if (!sabotage) return;
    const hands = this.players.filter(({ doing }) => doing?.kind === "repair" && doing.system === sabotage.system).length;
    if (hands) sabotage.repaired += ms / REPAIR_MS;
    if (sabotage.repaired >= 1) this.endSabotage();
    else if (sabotage.endsAt !== null && sabotage.endsAt <= state.clock) this.finish("impostor", `The ${sabotage.system === "o2" ? "oxygen ran out" : "reactor melted down"}.`);
  }

  private endSabotage() {
    const { state } = this;
    if (!state.sabotage) return;
    this.say(`${SYSTEM_NAME[state.sabotage.system]} repaired`, null, "good");
    state.sabotage = null;
    state.sabotageAt = state.clock + SABOTAGE_COOLDOWN;
    for (const player of this.players) {
      if (player.doing?.kind === "repair") player.doing = null;
      if (player.plan?.kind === "repair") this.endPlan(player, "done", "Repaired.");
    }
  }

  /** Between orders, ChatGPT does its tasks, or pretends to. It never kills, sabotages, reports or votes by itself. */
  private patrol(player: Player) {
    const { state } = this;
    if (!state.settings.patrol || player.plan || player.doing || state.clock - player.idleSince < IDLE_BEFORE_PATROL) return;
    // It stays with a body, so that ChatGPT has the time to report it.
    if (player.alive && state.bodies.some((body) => this.sees(player, body))) return;
    const next = this.nearestTask(player, false);
    player.plan = next ? { kind: "task", id: next, path: findPath(player, taskById.get(next)!) }
      : { kind: "wander", path: findPath(player, spotIn(this.pick(Object.values(ROOMS)).id, this.random)) };
  }

  private steer(player: Player, ms: number) {
    const { x, y } = player.input;
    const length = Math.hypot(x, y);
    if (length < 0.05) return;
    player.doing = null;
    const step = SPEED * ms / 1000 * Math.min(1, length);
    Object.assign(player, slide(player, (x / length) * step, (y / length) * step));
  }

  /** Walks along the path. True at the end of it. */
  private walk(player: Player, path: Point[], ms: number, speed = SPEED) {
    let step = speed * ms / 1000;
    while (path.length && step > 0) {
      const [next] = path;
      const away = distance(player, next);
      if (away <= step) { player.x = next.x; player.y = next.y; path.shift(); step -= away; } else {
        player.x += (next.x - player.x) / away * step; player.y += (next.y - player.y) / away * step; step = 0;
      }
    }
    return !path.length;
  }

  private endPlan(player: Player, status: "done" | "refused", note: string) {
    player.plan = null;
    if (player.order?.status === "active") {
      player.order = { ...player.order, status, note };
      this.tell(player, note, status === "done" ? "good" : "bad");
    }
  }

  private advance(player: Player, ms: number) {
    const { state } = this;
    const plan = player.plan!;
    switch (plan.kind) {
      case "walk":
        if (this.walk(player, plan.path, ms)) this.endPlan(player, "done", `You are in ${ROOMS[plan.room].name}.`);
        return;
      case "wander":
        if (this.walk(player, plan.path, ms)) this.endPlan(player, "done", "");
        return;
      case "task": {
        if (player.doing) return;
        if (!this.walk(player, plan.path, ms)) return;
        this.beginTask(player, plan.id, player.kind === "bot" ? TASK_MS + this.random() * 3000 : TASK_MS);
        return;
      }
      case "repair":
        if (state.sabotage?.system !== plan.system) return this.endPlan(player, "done", "Repaired.");
        if (this.walk(player, plan.path, ms)) player.doing = { kind: "repair", system: plan.system };
        return;
      case "follow": {
        const target = state.players[plan.color];
        if (!target?.alive) return this.endPlan(player, "refused", `${title(plan.color)} is not here any more.`);
        const visible = this.sees(player, target);
        if (visible) {
          plan.seenAt = state.clock;
          if (distance(player, target) < 1.5) { plan.path = []; return; }
          if (state.clock - plan.pathAt > 350) { plan.path = findPath(player, target); plan.pathAt = state.clock; }
        }
        if (this.walk(player, plan.path, ms, CHASE_SPEED) && !visible) this.endPlan(player, "refused", `You lost sight of ${title(plan.color)}.`);
        return;
      }
      case "kill": {
        const target = state.players[plan.color];
        if (!target?.alive || state.clock > plan.until || !this.sees(player, target))
          return this.endPlan(player, "refused", `${title(plan.color)} got away.`);
        if (distance(player, target) <= KILL_RANGE) {
          if (player.killAt > state.clock) return;
          this.strike(player, target);
          return;
        }
        if (state.clock - plan.pathAt > 250) { plan.path = findPath(player, target); plan.pathAt = state.clock; }
        this.walk(player, plan.path, ms, CHASE_SPEED);
        return;
      }
      case "vent":
        if (this.walk(player, plan.path, ms)) this.crawl(player, plan.to);
        return;
      case "report": {
        const body = state.bodies.find(({ color }) => color === plan.color);
        if (!body) return this.endPlan(player, "refused", "The body is gone.");
        if (distance(player, body) <= REPORT_RANGE || this.walk(player, plan.path, ms)) this.openMeeting(player, body);
        return;
      }
      case "meeting":
        if (distance(player, EMERGENCY_BUTTON) > USE_RANGE + 0.3 && !this.walk(player, plan.path, ms)) return;
        if (this.meetingBlock(player)) return this.endPlan(player, "refused", this.meetingBlock(player)!);
        this.openMeeting(player, null);
    }
  }

  // ==========================================================================
  // Tasks
  // ==========================================================================

  /** The nearest task that is open. In the current room first. */
  nearestTask(player: Player, roomFirst = true): string | null {
    const here = roomAt(player);
    const open = player.tasks.filter(({ done }) => !done).map(({ id }) => taskById.get(id)!);
    const rank = (spot: (typeof open)[number]) => distance(player, spot) - (roomFirst && spot.room === here ? 1000 : 0);
    return open.sort((a, b) => rank(a) - rank(b))[0]?.id ?? null;
  }

  beginTask(player: Player, id: string, ms = TASK_MS) {
    player.doing = { kind: "task", id, until: this.state.clock + ms };
    player.doingSince = this.state.clock;
    player.moving = false;
  }

  /** A person finished a mini-game. */
  humanTask(color: Color, id: string, step: "begin" | "done" | "cancel") {
    const player = this.state.players[color], spot = taskById.get(id);
    if (!player || !spot || this.state.phase !== "playing") return false;
    if (step === "cancel") { player.doing = null; return true; }
    if (!player.tasks.some((task) => task.id === id && !task.done) || distance(player, spot) > USE_RANGE + 0.8) return false;
    if (step === "begin") { this.beginTask(player, id); return true; }
    // Nobody finishes a task the moment they open it.
    if (player.doing?.kind !== "task" || player.doing.id !== id || this.state.clock - player.doingSince < 900) return false;
    this.completeTask(player, id);
    return true;
  }

  private completeTask(player: Player, id: string) {
    const spot = taskById.get(id)!;
    player.doing = null;
    player.brain.thinkAt = this.state.clock + 3000 + this.random() * 6000;
    const card = player.tasks.find((task) => task.id === id);
    if (card) card.done = true;
    if (player.alive) this.effect("done", player, player.color);
    const isFake = player.role === "impostor";
    if (player.plan?.kind === "task") this.endPlan(player, "done", isFake ? `You faked: ${spot.name}.` : `Task done: ${spot.name}.`);
    else this.tell(player, isFake ? `You faked: ${spot.name}.` : `Task done: ${spot.name}.`, "good");
    // It can fake them again, or it would stand out.
    if (isFake && player.tasks.every(({ done }) => done)) player.tasks = this.dealTasks();
    this.checkWin();
  }

  setRepairing(color: Color, on: boolean) {
    const player = this.state.players[color], system = this.state.sabotage?.system;
    if (!player || this.state.phase !== "playing") return;
    if (on && system && distance(player, REPAIRS[system]) <= USE_RANGE + 0.6) player.doing = { kind: "repair", system };
    else if (player.doing?.kind === "repair") player.doing = null;
  }

  // ==========================================================================
  // The impostor
  // ==========================================================================

  strike(killer: Player, victim: Player) {
    const { state } = this;
    if (killer.plan?.kind === "kill") this.endPlan(killer, "done", `You eliminated ${title(victim.color)}.`);
    killer.x = victim.x; killer.y = victim.y;
    killer.killAt = state.clock + state.settings.killCooldown * 1000;
    killer.doing = null;
    victim.alive = false; victim.killedBy = killer.color; victim.plan = null; victim.doing = null; victim.input = { x: 0, y: 0 };
    if (victim.order?.status === "active") victim.order = null;
    state.bodies.push({ color: victim.color, killer: killer.color, x: victim.x, y: victim.y, at: state.clock });
    const witnesses = this.effect("kill", victim, killer.color);
    for (const color of witnesses) {
      const witness = state.players[color]!;
      if (color !== killer.color && witness.alive) witness.brain.caught = { color: killer.color, how: "kill", place: placeName(victim), victim: victim.color };
    }
    this.checkWin();
  }

  crawl(player: Player, to: RoomId) {
    const exit = ventIn(to)!;
    const place = placeName(player);
    const before = this.effect("vent", player, player.color);
    player.x = exit.x; player.y = exit.y;
    const after = this.effect("vent", player, player.color);
    for (const color of new Set([...before, ...after])) {
      const witness = this.state.players[color]!;
      if (color !== player.color && witness.alive && !witness.brain.caught)
        witness.brain.caught = { color: player.color, how: "vent", place: before.includes(color) ? place : ROOMS[to].name, victim: null };
    }
    this.endPlan(player, "done", `You crawled to ${ROOMS[to].name}.`);
  }

  // ==========================================================================
  // Meetings
  // ==========================================================================

  private meetingBlock(player: Player): string | null {
    const { state } = this;
    if (!player.meetingsLeft) return "You already used your emergency meeting.";
    if (state.sabotage?.endsAt) return "Repair the ship first.";
    if (state.meetingAt > state.clock) return `The button works in ${Math.ceil((state.meetingAt - state.clock) / 1000)} s.`;
    return null;
  }

  private openMeeting(by: Player, body: Body | null) {
    const { state } = this;
    if (state.phase !== "playing") return;
    this.endPlan(by, "done", body ? "You reported the body." : "You called a meeting.");
    if (!body) by.meetingsLeft--;
    if (state.sabotage?.endsAt) { state.sabotage = null; state.sabotageAt = state.clock + SABOTAGE_COOLDOWN; }
    state.phase = "meeting";
    state.meeting = {
      by: by.color, body: body?.color ?? null, bodyRoom: body ? placeName(body) : null,
      endsAt: state.clock + state.settings.meetingSeconds * 1000, votes: {}, lines: [],
    };
    this.say(body ? `${title(by.color)} reported ${title(body.color)}'s body` : `${title(by.color)} called an emergency meeting`, by.color, "bad");
    for (const player of this.players) {
      player.knownDead = !player.alive;
      player.plan = null; player.doing = null; player.moving = false; player.input = { x: 0, y: 0 };
      if (player.order?.status === "active") player.order = null;
    }
    for (const player of this.living) if (this.isDriven(player)) botMeets(this, player);
  }

  private meet() {
    const { state } = this;
    const meeting = state.meeting!;
    for (const player of this.living) {
      if (!this.isDriven(player)) continue;
      const { brain } = player;
      // Somebody left during the meeting.
      if (!brain.voteAt) botMeets(this, player);
      while (brain.lines.length && brain.lines[0].at <= state.clock) this.chat(player, brain.lines.shift()!.text, brain.accuses);
      if (!meeting.votes[player.color] && brain.voteAt <= state.clock) this.vote(player, brain.choose(this, player));
      if (state.phase !== "meeting") return;
    }
    if (meeting.endsAt <= state.clock) this.count();
  }

  private chat(player: Player, text: string, accuses: Color | null = null) {
    const { meeting } = this.state;
    if (!meeting) return;
    const clean = text.replace(/\s+/g, " ").trim().slice(0, 160);
    if (!clean) return;
    meeting.lines.push({ id: this.state.nextId++, color: player.color, text: clean });
    if (meeting.lines.length > 40) meeting.lines.shift();
    for (const listener of this.living) if (listener !== player && this.isDriven(listener)) botHearsChat(this, listener, player, clean, accuses);
  }

  private vote(player: Player, target: Ballot) {
    const { meeting } = this.state;
    if (!meeting) return;
    meeting.votes[player.color] = target;
    this.say(`${player.kind === "chatgpt" ? "ChatGPT" : title(player.color)} · VOTED ${target.toUpperCase()}`, player.color);
    if (this.living.every(({ color }) => meeting.votes[color])) this.count();
  }

  private count() {
    const { state } = this;
    const { votes } = state.meeting!;
    const tally = new Map<Ballot, number>();
    for (const target of Object.values(votes)) tally.set(target, (tally.get(target) ?? 0) + 1);
    const ranked = [...tally].sort((a, b) => b[1] - a[1]);
    const tie = ranked.length > 1 && ranked[0][1] === ranked[1][1];
    const ejected = !ranked.length || tie || ranked[0][0] === "skip" ? null : state.players[ranked[0][0] as Color]!;
    if (ejected) { ejected.alive = false; ejected.knownDead = true; }
    state.phase = "result"; state.meeting = null;
    state.result = { ejected: ejected?.color ?? null, wasImpostor: ejected?.role === "impostor", tie, votes, until: state.clock + RESULT_MS };
    for (const { brain } of this.players) { brain.voteAt = 0; brain.lines = []; brain.caught = null; brain.sightings = {}; brain.accuses = null; }
  }

  // ==========================================================================
  // Orders. People, bots and ChatGPT all use these.
  // ==========================================================================

  /** Does it, or starts it. An order that already runs does not start again. */
  command(color: Color, command: Command, tool?: string): Outcome {
    const player = this.state.players[color];
    if (!player) return { status: "refused", note: "You have no seat." };
    const outcome = this.run(player, command);
    if (tool) {
      const label = this.label(command);
      const same = player.order?.status === "active" && player.order.label === label && outcome.status === "started";
      if (!same) player.order = {
        id: this.state.nextId++, tool, label, note: outcome.note,
        status: outcome.status === "started" ? "active" : outcome.status,
      };
      if (outcome.status === "refused") this.tell(player, outcome.note, "bad");
    }
    return outcome;
  }

  label(command: Command): string {
    switch (command.do) {
      case "walk_to": case "vent_to": return `${command.do.toUpperCase().replace("_", " ")} ${ROOMS[command.room].name.toUpperCase()}`;
      case "follow": case "kill": return `${command.do.toUpperCase()} ${title(command.color)}`;
      case "sabotage": return `SABOTAGE ${SYSTEM_NAME[command.system]}`;
      case "vote": return `VOTED ${command.target.toUpperCase()}`;
      default: return command.do.toUpperCase().replace("_", " ");
    }
  }

  private run(player: Player, command: Command): Outcome {
    const { state } = this;
    const refuse = (note: string, secret = false): Outcome => ({ status: "refused", note, ...(secret && { secret }) });
    const begin = (plan: Plan, note: string, secret = false): Outcome => {
      player.plan = plan; player.doing = null;
      return { status: "started", note, ...(secret && { secret }) };
    };

    if (command.do === "vote" || command.do === "send_chat") {
      if (state.phase !== "meeting") return refuse("There is no meeting now.");
      if (!player.alive) return refuse("You are out. Ghosts cannot talk or vote.");
      if (command.do === "send_chat") { this.chat(player, command.text); return { status: "done", note: "Everybody can read it." }; }
      const { votes } = state.meeting!, { target } = command;
      if (target !== "skip" && !state.players[target]?.alive) return refuse(`${target.toUpperCase()} is not a living player.`);
      if (votes[player.color] === target) return { status: "done", note: `Your vote for ${target.toUpperCase()} counts already.` };
      if (votes[player.color]) return refuse(`Your vote is locked: ${votes[player.color]!.toUpperCase()}.`);
      this.vote(player, target);
      return { status: "done", note: `You voted ${target.toUpperCase()}. The vote is locked.` };
    }

    if (state.phase !== "playing") return refuse(state.phase === "meeting" ? "A meeting is on. Talk, then vote." : "No match is running.");
    switch (command.do) {
      case "stop":
        player.plan = null; player.doing = null;
        return { status: "done", note: "You stand still." };
      case "walk_to": {
        const { room } = command;
        if (player.plan?.kind === "walk" && player.plan.room === room) return { status: "started", note: `On the way to ${ROOMS[room].name}.` };
        if (roomAt(player) === room && !player.plan) return { status: "done", note: `You are in ${ROOMS[room].name}.` };
        return begin({ kind: "walk", room, path: findPath(player, spotIn(room, this.random)) }, `Walking to ${ROOMS[room].name}.`);
      }
      case "follow": {
        const target = state.players[command.color];
        if (target === player) return refuse("That is you.");
        if (!target?.alive || !this.sees(player, target)) return refuse(`You cannot see ${title(command.color)}.`, true);
        if (player.plan?.kind === "follow" && player.plan.color === command.color) return { status: "started", note: `Following ${title(command.color)}.` };
        return begin({ kind: "follow", color: command.color, path: [], pathAt: -Infinity, seenAt: state.clock }, `Following ${title(command.color)}.`);
      }
      case "do_task": {
        if (player.doing?.kind === "task" || player.plan?.kind === "task") return { status: "started", note: "You are on a task already." };
        const id = this.nearestTask(player);
        if (!id) return refuse("All your tasks are done.", true);
        const spot = taskById.get(id)!;
        return begin({ kind: "task", id, path: findPath(player, spot) }, `${spot.name}, in ${ROOMS[spot.room].name}.`, true);
      }
      case "repair": {
        if (!state.sabotage) return refuse("Nothing is broken.");
        const { system } = state.sabotage;
        if (player.plan?.kind === "repair") return { status: "started", note: "You are on it already." };
        return begin({ kind: "repair", system, path: findPath(player, REPAIRS[system]) }, `${REPAIRS[system].name}, in ${ROOMS[REPAIRS[system].room].name}.`);
      }
      case "report_body": {
        if (!player.alive) return refuse("You are out.", true);
        const body = this.visibleBody(player);
        if (!body) return refuse("You see no body.", true);
        if (distance(player, body) <= REPORT_RANGE) { this.openMeeting(player, body); return { status: "done", note: "You reported the body." }; }
        return begin({ kind: "report", color: body.color, path: findPath(player, body) }, "Running to the body.", true);
      }
      case "call_meeting": {
        if (!player.alive) return refuse("You are out.", true);
        const block = this.meetingBlock(player);
        if (block) return refuse(block);
        if (distance(player, EMERGENCY_BUTTON) <= USE_RANGE + 0.3) { this.openMeeting(player, null); return { status: "done", note: "You called a meeting." }; }
        if (player.kind === "human") return refuse("Go to the button in the Cafeteria.");
        if (player.plan?.kind === "meeting") return { status: "started", note: "On the way to the button." };
        return begin({ kind: "meeting", path: findPath(player, EMERGENCY_BUTTON) }, "Walking to the button in the Cafeteria.");
      }
    }

    // Only for the impostor. The refusals say nothing in the chat, because the reason would give the role away.
    if (player.role !== "impostor") return refuse("Only the impostor can do that. You are a CREWMATE.", true);
    if (!player.alive && command.do !== "sabotage") return refuse("You are out.", true);
    switch (command.do) {
      case "sabotage": {
        if (state.sabotage) return state.sabotage.system === command.system
          ? { status: "done", note: `${SYSTEM_NAME[command.system]} is down already.`, secret: true } : refuse("Another system is down.", true);
        if (state.sabotageAt > state.clock) return refuse(`Sabotage is ready in ${Math.ceil((state.sabotageAt - state.clock) / 1000)} s.`, true);
        state.sabotage = { system: command.system, repaired: 0, endsAt: command.system === "lights" ? null : state.clock + CRITICAL_MS };
        this.say(command.system === "lights" ? "THE LIGHTS ARE OUT" : command.system === "o2" ? "OXYGEN IS RUNNING OUT" : "REACTOR MELTDOWN", null, "bad");
        return { status: "done", note: `You sabotaged: ${SYSTEM_NAME[command.system]}.`, secret: true };
      }
      case "kill": {
        const target = state.players[command.color];
        if (target === player) return refuse("That is you.", true);
        if (!target?.alive || !this.sees(player, target)) return refuse(`You cannot see ${title(command.color)}.`, true);
        const wait = player.killAt - state.clock;
        const near = distance(player, target) <= KILL_RANGE;
        // ChatGPT needs a moment to answer, so it may ask a little early, or from a few steps away.
        const slack = player.kind === "human" ? 0 : 3000;
        if (wait > slack) return refuse(`You can kill in ${Math.ceil(wait / 1000)} s.`, true);
        if (near && wait <= 0) { this.strike(player, target); return { status: "done", note: `You eliminated ${title(command.color)}.`, secret: true }; }
        if (player.kind === "human") return refuse("Too far away.", true);
        if (player.plan?.kind === "kill" && player.plan.color === command.color) return { status: "started", note: "You are after them already.", secret: true };
        return begin({ kind: "kill", color: command.color, path: [], pathAt: -Infinity, until: state.clock + 7000 }, `Going for ${title(command.color)}.`, true);
      }
      case "vent_to": {
        const vent = ventIn(roomAt(player));
        if (!vent) return refuse("There is no vent here.", true);
        if (vent.room === command.room) return refuse("You are in that room.", true);
        if (!vent.links.includes(command.room)) return refuse(`This vent goes to ${vent.links.map((id) => ROOMS[id].name).join(" and ")}.`, true);
        if (distance(player, vent) <= USE_RANGE) { this.crawl(player, command.room); return { status: "done", note: `You crawled to ${ROOMS[command.room].name}.`, secret: true }; }
        if (player.kind === "human") return refuse("Go to the vent.", true);
        return begin({ kind: "vent", from: vent.room, to: command.room, path: findPath(player, vent) }, "Going into the vent.", true);
      }
    }
  }

  visibleBody(player: Player): Body | null {
    return this.state.bodies.filter((body) => this.sees(player, body)).sort((a, b) => distance(player, a) - distance(player, b))[0] ?? null;
  }

  // ==========================================================================
  // What one player may see
  // ==========================================================================

  view(color: Color | null): View {
    const { state } = this;
    const { clock } = state;
    const player = color ? state.players[color] : undefined;
    const inMatch = state.phase !== "lobby";
    const seconds = (at: number) => Math.max(0, Math.ceil((at - clock) / 1000));
    const visible = state.phase === "over" || !player ? this.players : this.players.filter((other) =>
      other !== player && (other.alive || !player.alive) && (!inMatch || this.sees(player, other)));
    return {
      phase: state.phase, room: state.room, settings: state.settings,
      roster: this.players.map(({ color: id, name, kind, connected, knownDead, speaking }) =>
        ({ color: id, name, kind, connected, host: id === state.host, alive: !(state.phase === "over" ? !state.players[id]!.alive : knownDead), speaking })),
      you: player ? this.self(player) : null,
      // Somebody without a seat gets no positions during a match.
      seen: !player && inMatch && state.phase !== "over" ? [] : visible.filter((other) => other !== player)
        .map(({ color: id, x, y, left, moving, doing, alive }) => ({ color: id, x: round(x), y: round(y), left, moving, busy: doing !== null, ghost: !alive })),
      bodies: player ? state.bodies.filter((body) => this.sees(player, body)).map(({ color: id, x, y }) => ({ color: id, x: round(x), y: round(y) })) : [],
      effects: player ? state.effects.filter(({ seenBy }) => seenBy.includes(player.color)).map(({ id, kind, x, y, color: who }) => ({ id, kind, x, y, color: who })) : [],
      progress: inMatch ? this.progress : 0,
      sabotage: state.sabotage && { system: state.sabotage.system, repaired: state.sabotage.repaired, endsIn: state.sabotage.endsAt && seconds(state.sabotage.endsAt) },
      meeting: state.meeting && { ...state.meeting, endsIn: seconds(state.meeting.endsAt) },
      result: state.result && { ...state.result, endsIn: seconds(state.result.until) },
      over: state.over && { ...state.over, roles: Object.fromEntries(this.players.map(({ color: id, role }) => [id, role])) },
      feed: state.feed.map(({ id, text, color: who, tone }) => ({ id, text, color: who, tone })),
    };
  }

  private self(player: Player): Self {
    const { state } = this;
    const { clock } = state;
    const playing = state.phase === "playing";
    const isImpostor = player.role === "impostor";
    const seconds = (at: number) => Math.max(0, Math.ceil((at - clock) / 1000));
    const reach = (at: Point, range: number) => distance(player, at) <= range;
    const target = playing && isImpostor && player.alive && player.killAt <= clock
      ? this.living.filter((other) => other !== player && reach(other, KILL_RANGE) && this.sees(player, other)).sort((a, b) => distance(player, a) - distance(player, b))[0] : undefined;
    const body = playing && player.alive ? this.visibleBody(player) : null;
    const vent = ventIn(roomAt(player));
    const { sabotage } = state;
    return {
      color: player.color, role: player.role, alive: player.alive, x: round(player.x), y: round(player.y), left: player.left, moving: player.moving,
      vision: state.phase === "lobby" ? 0 : this.vision(player), tasks: player.tasks, doing: player.doing,
      killIn: isImpostor ? seconds(player.killAt) : 0, sabotageIn: isImpostor ? seconds(state.sabotageAt) : 0,
      meetingIn: seconds(state.meetingAt), meetingsLeft: player.meetingsLeft,
      can: {
        kill: target?.color ?? null,
        report: body && reach(body, REPORT_RANGE) ? body.color : null,
        task: playing ? player.tasks.find(({ id, done }) => !done && reach(taskById.get(id)!, USE_RANGE))?.id ?? null : null,
        repair: playing && sabotage && reach(REPAIRS[sabotage.system], USE_RANGE) ? sabotage.system : null,
        meeting: playing && player.alive && reach(EMERGENCY_BUTTON, USE_RANGE + 0.3) && !this.meetingBlock(player),
        vent: playing && isImpostor && player.alive && vent && reach(vent, USE_RANGE) ? vent.links : [],
      },
      toast: player.toast && { text: player.toast.text, tone: player.toast.tone },
      order: player.order,
      route: player.kind === "chatgpt" ? player.plan?.path.map(({ x, y }) => ({ x: round(x), y: round(y) })) ?? [] : [],
      killedBy: player.killedBy,
    };
  }
}

const round = (value: number) => Math.round(value * 100) / 100;
